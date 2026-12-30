/** @type {import('next').NextConfig} */
const nextConfig = {
  compress: true,
  // The site serves its own pre-sized images, so the optimizer endpoint stays closed.
  images: { unoptimized: true },
  // There is only one page and its styles are few: with them inside, a slow phone paints as soon as it arrives.
  experimental: { inlineCss: true },
};

export default nextConfig;
