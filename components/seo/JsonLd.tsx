/**
 * Renders a JSON-LD block. Server component — no client bundle cost.
 *
 * Must be a native `<script>` (not `next/script`) so the JSON-LD is present in
 * the prerendered HTML. `<` is escaped so a string value can never close the
 * script tag early.
 */
export function JsonLd({ data }: { data: unknown }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(data).replace(/</g, "\\u003c"),
      }}
    />
  );
}
