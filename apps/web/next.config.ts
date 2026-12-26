import type { NextConfig } from 'next';

if (process.env.VERCEL === '1') {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim() ?? '';
  const wsUrl = process.env.NEXT_PUBLIC_WS_URL?.trim() ?? '';
  if (!apiUrl.startsWith('https://')) {
    throw new Error(
      'NEXT_PUBLIC_API_URL must be an https:// URL for Vercel production builds.',
    );
  }
  if (!wsUrl.startsWith('wss://')) {
    throw new Error(
      'NEXT_PUBLIC_WS_URL must be a wss:// URL for Vercel production builds.',
    );
  }
}

const nextConfig: NextConfig = {
  transpilePackages: ['@krikbuzz/shared-types', '@krikbuzz/api-contracts'],
};

export default nextConfig;
