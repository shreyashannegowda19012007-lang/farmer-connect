import sharp from 'sharp';
import { AiExecutionMode, QualityAssessmentSource } from '@prisma/client';
import { ENV } from '../../../config/env';

export interface VisionAnalysisInput {
  buffer: Buffer;
  mimeType: string;
  cropHint?: string;
  filename?: string;
}

export interface VisionAnalysisResult {
  predictedCrop: string;
  predictedGrade: 'A' | 'B' | 'C';
  freshnessScore: number;
  defectTags: string[];
  confidenceScore: number;
  source: QualityAssessmentSource;
  mode: AiExecutionMode;
  provider: string;
  modelVersion: string;
  fallbackUsed: boolean;
  latencyMs: number;
}

export interface VisionQualityProvider {
  analyzeImage(input: VisionAnalysisInput): Promise<VisionAnalysisResult>;
}

function normalizeCropGuess(cropHint?: string, filename?: string): string | null {
  const candidate = `${cropHint || ''} ${filename || ''}`.toLowerCase();
  for (const crop of ['Tomato', 'Onion', 'Potato', 'Mango', 'Guava', 'Papaya', 'Watermelon', 'Carrot', 'Cabbage', 'Banana']) {
    if (candidate.includes(crop.toLowerCase())) {
      return crop;
    }
  }
  return cropHint && cropHint.trim() ? cropHint.trim() : null;
}

export class HeuristicImageFallbackProvider implements VisionQualityProvider {
  async analyzeImage(input: VisionAnalysisInput): Promise<VisionAnalysisResult> {
    const startedAt = Date.now();
    const img = sharp(input.buffer);
    let meta: Awaited<ReturnType<typeof img.metadata>>;
    let stats: Awaited<ReturnType<typeof img.stats>>;
    try {
      [meta, stats] = await Promise.all([img.metadata(), img.stats()]);
    } catch {
      throw new Error('VALIDATION:Unreadable or corrupted image file');
    }

    const numOr = (val: number | undefined, fallback: number) =>
      typeof val === 'number' && Number.isFinite(val) ? val : fallback;

    const r = numOr(stats.channels[0]?.mean, 120);
    const g = numOr(stats.channels[1]?.mean, 120);
    const b = numOr(stats.channels[2]?.mean, 120);
    const rStd = numOr(stats.channels[0]?.stdev, 0);
    const gStd = numOr(stats.channels[1]?.stdev, 0);

    const width = meta.width || 1;
    const height = meta.height || 1;
    const avgMean = (r + g + b) / 3;
    const avgStd = (rStd + gStd) / 2;
    const maxCh = Math.max(r, g, b);
    const minCh = Math.min(r, g, b);
    const chromaSpread = maxCh - minCh;

    let predictedCrop = normalizeCropGuess(input.cropHint, input.filename);
    if (!predictedCrop) {
      if (r > g * 1.18 && r > b * 1.2) {
        predictedCrop = 'Tomato';
      } else if (g > r * 1.12 && g > b * 1.15) {
        predictedCrop = 'Guava';
      } else if (r > 150 && g > 120 && b < 95) {
        predictedCrop = 'Mango';
      } else if (avgMean > 130 && chromaSpread < 35) {
        predictedCrop = 'Potato';
      } else {
        predictedCrop = 'Onion';
      }
    }

    // Score resolution, lighting balance, uniformity & chroma without static hardcoding
    const pixelCount = width * height;
    const resolutionBonus = pixelCount >= 120_000 ? 12 : pixelCount >= 10_000 ? 7 : 3;
    const luminancePenalty = avgMean < 45 || avgMean > 240 ? 14 : avgMean < 75 ? 6 : 0;
    const blemishPenalty = avgStd > 68 ? 16 : avgStd > 52 ? 8 : 0;
    const vibrancyBonus = Math.min(18, Math.round(chromaSpread / 6));

    const rawScore = 64 + resolutionBonus + vibrancyBonus - luminancePenalty - blemishPenalty;
    const freshnessScore = Math.max(35, Math.min(98, Math.round(rawScore)));
    const predictedGrade: 'A' | 'B' | 'C' =
      freshnessScore >= 82 ? 'A' : freshnessScore >= 65 ? 'B' : 'C';

    const defectTags: string[] = [];
    if (pixelCount < 2500) defectTags.push('low_resolution_sample');
    if (luminancePenalty >= 10) defectTags.push('exposure_variance');
    if (blemishPenalty >= 8) defectTags.push('surface_texture_variance');
    if (defectTags.length === 0) defectTags.push('uniform_color', 'clean_surface');

    const confidenceRaw = 0.62 + (pixelCount >= 10_000 ? 0.14 : 0.04) - blemishPenalty * 0.008;
    const confidenceScore = Number(Math.max(0.45, Math.min(0.89, confidenceRaw)).toFixed(2));

    return {
      predictedCrop,
      predictedGrade,
      freshnessScore,
      defectTags,
      confidenceScore,
      source: QualityAssessmentSource.IMAGE_HEURISTIC_FALLBACK,
      mode: AiExecutionMode.FALLBACK_SIMULATION,
      provider: 'sharp-heuristic-v1',
      modelVersion: `sharp-${width}x${height}-v1.0`,
      fallbackUsed: true,
      latencyMs: Math.max(1, Date.now() - startedAt),
    };
  }
}

export class HostedVisionProvider implements VisionQualityProvider {
  private readonly fallback = new HeuristicImageFallbackProvider();

  private parseStrictModelOutput(rawText: string, startedAt: number, provider: string, modelVersion: string): VisionAnalysisResult | null {
    const cleaned = rawText.replace(/```json|```/g, '').trim();
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return null;
    const parsed = JSON.parse(match[0]);
    const crop = typeof parsed.predictedCrop === 'string' && parsed.predictedCrop.trim() ? parsed.predictedCrop.trim() : null;
    const grade = ['A', 'B', 'C'].includes(String(parsed.predictedGrade).toUpperCase())
      ? (String(parsed.predictedGrade).toUpperCase() as 'A' | 'B' | 'C')
      : null;
    const freshness = Number(parsed.freshnessScore);
    const conf = Number(parsed.confidenceScore);
    if (!crop || !grade || !Number.isFinite(freshness) || !Number.isFinite(conf)) {
      return null;
    }
    return {
      predictedCrop: crop,
      predictedGrade: grade,
      freshnessScore: Math.max(0, Math.min(100, Math.round(freshness))),
      defectTags: Array.isArray(parsed.defectTags) ? parsed.defectTags.slice(0, 6).map(String) : ['verified_visual'],
      confidenceScore: Number(Math.max(0, Math.min(1, conf)).toFixed(2)),
      source: QualityAssessmentSource.HOSTED_VISION_API,
      mode: AiExecutionMode.LIVE_AI,
      provider,
      modelVersion,
      fallbackUsed: false,
      latencyMs: Math.max(1, Date.now() - startedAt),
    };
  }

  async analyzeImage(input: VisionAnalysisInput): Promise<VisionAnalysisResult> {
    const mode = (ENV.AI_VISION_PROVIDER || 'fallback').toLowerCase();
    const startedAt = Date.now();
    const safeCropHint = (input.cropHint || 'unknown')
      .replace(/[^\w\s-]/g, ' ')
      .trim()
      .slice(0, 40) || 'unknown';
    const prompt = `Inspect this agricultural produce photo (optional crop hint: ${safeCropHint}). Return strictly minified JSON with keys: predictedCrop (string), predictedGrade ("A"|"B"|"C"), freshnessScore (integer 0-100), defectTags (string array), confidenceScore (float 0-1). Do not include markdown or explanations.`;

    if (mode === 'gemini' && ENV.GEMINI_API_KEY) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 10_000);
      try {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(ENV.GEMINI_API_KEY)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: ctrl.signal,
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    { text: prompt },
                    { inline_data: { mime_type: input.mimeType, data: input.buffer.toString('base64') } },
                  ],
                },
              ],
            }),
          }
        );
        if (resp.ok) {
          const json: any = await resp.json();
          const text = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
          const parsed = this.parseStrictModelOutput(text, startedAt, 'gemini', 'gemini-2.5-flash');
          if (parsed) return parsed;
        }
      } catch {
        // Automatic fallback below on timeout/API failure
      } finally {
        clearTimeout(timer);
      }
    }

    if (mode === 'openai' && ENV.OPENAI_API_KEY) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 10_000);
      try {
        const resp = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ENV.OPENAI_API_KEY}`,
          },
          signal: ctrl.signal,
          body: JSON.stringify({
            model: 'gpt-4o-mini',
            messages: [
              {
                role: 'user',
                content: [
                  { type: 'text', text: prompt },
                  {
                    type: 'image_url',
                    image_url: { url: `data:${input.mimeType};base64,${input.buffer.toString('base64')}` },
                  },
                ],
              },
            ],
            max_tokens: 200,
          }),
        });
        if (resp.ok) {
          const json: any = await resp.json();
          const text = json?.choices?.[0]?.message?.content || '';
          const parsed = this.parseStrictModelOutput(text, startedAt, 'openai', 'gpt-4o-mini');
          if (parsed) return parsed;
        }
      } catch {
        // Automatic fallback below
      } finally {
        clearTimeout(timer);
      }
    }

    return await this.fallback.analyzeImage(input);
  }
}

export function getVisionQualityProvider(): VisionQualityProvider {
  const mode = (ENV.AI_VISION_PROVIDER || 'fallback').toLowerCase();
  if (mode === 'gemini' || mode === 'openai') {
    return new HostedVisionProvider();
  }
  return new HeuristicImageFallbackProvider();
}
