import { classifyFile } from './file-filter.js';

describe('classifyFile', () => {
  it.each([
    ['src/api/client.ts', 'analyze'],
    ['src/api/client.test.ts', 'analyze'],
    ['config/routes.json', 'analyze'],
    ['.github/workflows/ci.yml', 'analyze'],
    ['README.md', 'context'],
    ['package-lock.json', 'metadata'],
    ['assets/logo.png', 'metadata'],
    ['node_modules/react/index.js', 'exclude'],
    ['dist/app.js', 'exclude'],
    ['public/app.min.js', 'exclude'],
    ['.env.production', 'exclude'],
    ['deploy/server.pem', 'exclude'],
    ['keys/id_rsa', 'exclude'],
  ])('%s → %s', (path, decision) => {
    expect(classifyFile(path).decision).toBe(decision);
  });
});
