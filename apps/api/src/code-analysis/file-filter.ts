/**
 * ai-code-analysis.md §4 file selection policy.
 *  - analyze:  send the (redacted) diff
 *  - context:  send only if budget remains (docs, minor config)
 *  - metadata: file name and stats only, never content
 *  - exclude:  not mentioned to the model at all beyond counts
 */
export type FileDecision = 'analyze' | 'context' | 'metadata' | 'exclude';

export interface FileClassification {
  decision: FileDecision;
  reason: string;
  priority: number; // lower is more important
}

const EXCLUDED_DIRS =
  /(^|\/)(node_modules|dist|build|out|vendor|\.next|\.nuxt|coverage|target|bower_components|__pycache__|\.venv|venv)\//i;
const GENERATED =
  /(\.min\.(js|css)$|\.bundle\.js$|\.map$|(^|\/)generated\/|\.generated\.|\.pb\.go$|_pb2\.py$|\.g\.dart$)/i;
const LOCKFILES =
  /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|Cargo\.lock|Gemfile\.lock|poetry\.lock|Pipfile\.lock|composer\.lock|go\.sum|mix\.lock|packages\.lock\.json|gradle\.lockfile)$/i;
const SECRET_FILES =
  /(^|\/)(\.env(\..*)?|\.npmrc|\.pypirc|\.netrc|id_(rsa|dsa|ecdsa|ed25519)|credentials(\.json)?|secrets?\.(ya?ml|json)|.*\.(pem|key|p12|pfx|jks|keystore|crt|cer|der))$/i;
const BINARY =
  /\.(png|jpe?g|gif|bmp|ico|webp|avif|tiff?|psd|svgz|mp[34]|mov|avi|webm|wav|ogg|flac|zip|gz|tgz|bz2|xz|7z|rar|tar|jar|war|exe|dll|so|dylib|bin|wasm|pdf|docx?|xlsx?|pptx?|ttf|otf|woff2?|eot|sqlite|db|class|o|a|pyc)$/i;
const TESTS =
  /(^|\/)(__tests__|tests?|spec|e2e)\/|\.(test|spec|e2e-spec)\.[a-z]+$|_test\.(go|py)$/i;
const DOCS = /\.(md|mdx|rst|adoc|txt)$|(^|\/)docs?\//i;
const CONFIG =
  /\.(ya?ml|toml|ini|cfg|conf|properties|xml|gradle|tf|hcl)$|(^|\/)(Dockerfile|Makefile|\.github\/workflows\/)|\.config\.[cm]?[jt]s$|(^|\/)(tsconfig|jsconfig)[^/]*\.json$/i;
const JSON_FILE = /\.json$/i;

export function classifyFile(path: string): FileClassification {
  if (SECRET_FILES.test(path))
    return { decision: 'exclude', reason: 'credential-file', priority: 99 };
  if (EXCLUDED_DIRS.test(path))
    return { decision: 'exclude', reason: 'build-or-vendor', priority: 99 };
  if (GENERATED.test(path))
    return { decision: 'exclude', reason: 'generated', priority: 99 };
  if (LOCKFILES.test(path))
    return { decision: 'metadata', reason: 'lockfile', priority: 90 };
  if (BINARY.test(path))
    return { decision: 'metadata', reason: 'binary-or-media', priority: 90 };
  if (TESTS.test(path))
    return { decision: 'analyze', reason: 'test', priority: 2 };
  if (DOCS.test(path))
    return { decision: 'context', reason: 'documentation', priority: 5 };
  if (CONFIG.test(path))
    return { decision: 'analyze', reason: 'configuration', priority: 3 };
  // JSON isn't blanket-excluded: it often holds real configuration or business rules.
  if (JSON_FILE.test(path))
    return { decision: 'analyze', reason: 'json', priority: 4 };
  return { decision: 'analyze', reason: 'source', priority: 1 };
}
