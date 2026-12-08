import { exec } from 'node:child_process';
import crypto from 'node:crypto';
import http from 'node:http';
import { getSpotifyConfig, loadDotEnvIfPresent, validateRedirectUri } from './config.js';
import {
  TokenStore,
  buildAuthorizeUrl,
  exchangeCodeForToken,
  generatePkcePair,
} from './spotify/auth.js';

function openBrowser(url: string): void {
  const platform = process.platform;
  if (platform === 'win32') {
    exec(`cmd /c start "" "${url}"`);
    return;
  }
  if (platform === 'darwin') {
    exec(`open "${url}"`);
    return;
  }
  exec(`xdg-open "${url}"`);
}

function renderHtml(title: string, message: string, isError = false): string {
  const color = isError ? '#ef4444' : '#1db954';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${title}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #121212; color: #f5f5f5; display: grid; place-items: center; min-height: 100vh; margin: 0; }
    .card { max-width: 480px; padding: 32px; border-radius: 14px; background: #1e1e1e; border: 1px solid #2e2e2e; }
    h1 { margin: 0 0 12px; color: ${color}; font-size: 22px; }
    p { margin: 0; line-height: 1.5; color: #d4d4d4; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${title}</h1>
    <p>${message}</p>
  </div>
</body>
</html>`;
}

async function main(): Promise<void> {
  loadDotEnvIfPresent();
  const config = getSpotifyConfig();
  const redirectUrl = validateRedirectUri(config.redirectUri);
  const tokenStore = new TokenStore(config.dataDir);

  const { verifier, challenge } = generatePkcePair();
  const state = crypto.randomBytes(16).toString('hex');
  const authorizeUrl = buildAuthorizeUrl({
    clientId: config.clientId,
    redirectUri: config.redirectUri,
    codeChallenge: challenge,
    state,
  });

  const listenHost = redirectUrl.hostname.replace(/^\[|\]$/g, '');
  const listenPort = redirectUrl.port ? Number(redirectUrl.port) : 80;
  const expectedPath = redirectUrl.pathname || '/';

  await new Promise<void>((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        const reqUrl = new URL(req.url ?? '/', redirectUrl.origin);
        if (reqUrl.pathname !== expectedPath) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not found');
          return;
        }

        const oauthError = reqUrl.searchParams.get('error');
        if (oauthError) {
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(
            renderHtml('Spotify Authorization Failed', `Spotify returned: ${oauthError}`, true),
          );
          server.close(() => reject(new Error(`Spotify authorization denied: ${oauthError}`)));
          return;
        }

        const returnedState = reqUrl.searchParams.get('state');
        const code = reqUrl.searchParams.get('code');
        if (!code || returnedState !== state) {
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(renderHtml('Invalid OAuth State', 'Missing code or mismatched state.', true));
          server.close(() => reject(new Error('Invalid OAuth callback: missing code or state mismatch.')));
          return;
        }

        const tokens = await exchangeCodeForToken({
          clientId: config.clientId,
          redirectUri: config.redirectUri,
          code,
          codeVerifier: verifier,
        });

        await tokenStore.save(tokens);

        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          renderHtml(
            'Spotify Guru MCP Connected',
            'Authorization succeeded and tokens were saved locally. You can close this tab and return to your terminal or AI client.',
          ),
        );

        console.log(`\nAuthorization complete! Tokens saved to: ${tokenStore.path}`);
        server.close(() => resolve());
      } catch (error) {
        res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(renderHtml('Unexpected Error', (error as Error).message, true));
        server.close(() => reject(error));
      }
    });

    server.on('error', reject);
    server.listen(listenPort, listenHost, () => {
      console.log(`Listening for Spotify OAuth callback on ${config.redirectUri}`);
      console.log('\nOpening browser for Spotify authorization...');
      console.log(`If the browser does not open automatically, visit:\n${authorizeUrl}\n`);
      openBrowser(authorizeUrl);
    });
  });
}

main().catch((error) => {
  console.error(`Auth error: ${(error as Error).message}`);
  process.exit(1);
});
