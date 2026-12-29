/** @type {import('next').NextConfig} */
const nextConfig = {
  compress: true,
  // The site serves its own pre-sized images, so the optimizer endpoint stays closed.
  images: { unoptimized: true },
};

export default nextConfig;
