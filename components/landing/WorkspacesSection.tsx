import { Check, Glasses, Store } from "lucide-react";
import { Reveal } from "./Reveal";
import { CARD, Section, SectionHeading } from "./ui";
import WorkspaceExplorer from "./WorkspaceExplorer";

const PANELS = [
  {
    kind: "owner" as const,
    accent: "blue",
    icon: Store,
    title: "Owner panel",
    lead: "See every shop without standing in one.",
    points: ["All shops, or one", "Set staff access", "Eva AI and promotions"],
  },
  {
    kind: "shop" as const,
    accent: "teal",
    icon: Glasses,
    title: "Shop panel",
    lead: "Finish the bill while the customer is still at the counter.",
    points: ["Only their own shop", "Bills offline", "Barcode and thermal print"],
  },
];

export default function WorkspacesSection() {
  return (
    <Section id="workspaces" tone="mint">
      <SectionHeading id="workspaces-heading" title="Two panels." accent="Each person sees only what they need.">
        Owners get the full picture. Counter staff get speed. Both work on the
        same live records.
      </SectionHeading>

      <div className="mt-7 grid gap-3.5 lg:mt-9 lg:grid-cols-2">
        {PANELS.map(({ kind, accent, icon: Icon, title, lead, points }, i) => (
          <Reveal key={kind} delay={i * 90}>
            <article data-glow data-accent={accent} className={`${CARD} flex h-full flex-col p-4 sm:p-5`}>
              <div className="flex items-center gap-3">
                <span className="lp-tile"><Icon className="size-[18px]" aria-hidden="true" /></span>
                <div>
                  <h3 className="text-lg font-bold leading-tight tracking-[-0.02em] text-slate-900">{title}</h3>
                  <p className="text-sm text-slate-600">{lead}</p>
                </div>
              </div>
              <ul className="mb-4 mt-3.5 flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-slate-700">
                {points.map((point) => (
                  <li key={point} className="flex items-center gap-1.5">
                    <Check className="size-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                    {point}
                  </li>
                ))}
              </ul>
              <div className="mt-auto">
                <WorkspaceExplorer kind={kind} />
              </div>
            </article>
          </Reveal>
        ))}
      </div>
    </Section>
  );
}
