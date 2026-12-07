import path from 'path';
import SwaggerParser from '@readme/openapi-parser';

async function main() {
  const specPath = path.resolve(__dirname, '../openapi/openapi.yaml');
  const result = await SwaggerParser.validate(specPath);
  if (!result.valid) {
    console.error('OpenAPI validation failed:', result);
    process.exit(1);
  }
  const doc = (await SwaggerParser.parse(specPath)) as { openapi?: string; info?: { title?: string; version?: string } };
  console.log(`OpenAPI validation passed: ${doc.info?.title} v${doc.info?.version} (OpenAPI ${doc.openapi})`);
}

main().catch(err => {
  console.error('OpenAPI validation failed:', err);
  process.exit(1);
});
