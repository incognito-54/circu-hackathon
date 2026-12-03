const apiOrigin = process.env.CIRCU_API_ORIGIN;
if (!apiOrigin) throw new Error('Set CIRCU_API_ORIGIN to the Cloud Run service origin.');

const backend = new URL(apiOrigin);
if (backend.protocol !== 'https:' || backend.href !== backend.origin + '/') {
  throw new Error('CIRCU_API_ORIGIN must be an HTTPS origin without a path or credentials.');
}

export const config = {
  framework: 'vite',
  buildCommand: 'npm run build',
  outputDirectory: 'dist',
  rewrites: [{ source: '/api/:path*', destination: `${backend.origin}/api/:path*` }],
};
