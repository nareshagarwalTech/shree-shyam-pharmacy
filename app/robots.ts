import type { MetadataRoute } from 'next';

// Well-behaved crawlers stay on the public pages. (Bad bots ignore this;
// the staff pages are protected by login and the /api/db gateway, not by
// robots.txt.)
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/dashboard', '/manager', '/api/'] }],
  };
}
