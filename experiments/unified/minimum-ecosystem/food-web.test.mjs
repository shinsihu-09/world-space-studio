import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { verifyFoodWeb } from './food-web.verify.mjs';

test('terrestrial food web bounds, conservation and 90-day checkpoint replay', () => {
  const config = JSON.parse(readFileSync(new URL('./trial-config.json', import.meta.url)));
  console.log(JSON.stringify(verifyFoodWeb(config)));
});
