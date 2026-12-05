import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const port = Number(process.env.E2E_PORT ?? 4173);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('E2E_PORT must be an integer from 1 to 65535');
export const baseURL = `http://127.0.0.1:${port}`;
export const outputRoot = fileURLToPath(new URL('../test-results/e2e/', import.meta.url));
for (const folder of ['artifacts', 'logs']) fs.mkdirSync(`${outputRoot}/${folder}`, { recursive: true });
