import { Role } from '@prisma/client';
import { prisma } from '../src/infra/prisma';
import { aiEvaluationService } from '../src/modules/ai/evaluation/evaluation.service';

async function main() {
  const result = await aiEvaluationService.runFullEvaluation(null, Role.ADMIN);
  console.log(JSON.stringify(result, null, 2));
  if (!result.allPassed) {
    throw new Error('AI evaluation threshold gate failed');
  }
}

main()
  .catch(err => {
    console.error('AI EVALUATION FAILED:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
