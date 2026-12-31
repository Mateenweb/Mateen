/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'export',          // ملفات ثابتة (HTML) تتنشر مع الموقع الحالي
  trailingSlash: false,      // /html/about.html بدل /html/about/index.html
  images: { unoptimized: true },
  reactStrictMode: true,
};
export default nextConfig;
