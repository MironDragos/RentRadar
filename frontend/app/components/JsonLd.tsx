import { jsonLd } from "../lib/seo";

/** Schema.org data that search engines read; invisible on the page. */
export default function JsonLd({ data }: { data: object }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(data) }} />;
}
