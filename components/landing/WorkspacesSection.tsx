import { Check } from "lucide-react";
import { Reveal } from "./Reveal";
import { CONTAINER, SectionHeading } from "./ui";
import WorkspaceExplorer from "./WorkspaceExplorer";

const PANELS = [
  {
    kind: "owner" as const,
    title: "Owner panel",
    lead: "For the person who answers for every shop. See all of them without standing in any of them.",
    points: ["All shops together, or one at a time", "Decides what each manager can open", "Includes Eva AI and promotions"],
  },
  {
    kind: "shop" as const,
    title: "Shop panel",
    lead: "For the manager and staff at the counter. Built to finish the bill while the customer is still standing there.",
    points: ["Shows only the shop they work in", "Keeps billing when the internet drops", "Works with barcode and thermal printers"],
  },
];

export default function WorkspacesSection() {
  return (
    <section id="workspaces" aria-labelledby="workspaces-heading" className="scroll-mt-20 bg-white py-16 sm:py-24">
      <div className={CONTAINER}>
        <SectionHeading id="workspaces-heading" title="Two panels," accent="because owners and counters need different things.">
          Both work on the same live records. Each person signs in to the one
          that fits their job.
        </SectionHeading>

        <div className="mt-10 grid gap-4 lg:mt-14 lg:grid-cols-2">
          {PANELS.map(({ kind, title, lead, points }, i) => {
            const dark = kind === "owner";
            return (
              <Reveal key={kind} delay={i * 100}>
                <article
                  className={`flex h-full flex-col rounded-3xl p-5 sm:p-8 ${
                    dark ? "bg-[#0b1530] text-white" : "border border-[#dfe7f2] bg-white text-slate-900"
                  }`}
                >
                  <h3 className="text-2xl font-bold tracking-[-0.025em]">{title}</h3>
                  <p className={`mt-2 max-w-md leading-relaxed ${dark ? "text-slate-300" : "text-slate-600"}`}>{lead}</p>
                  <ul className={`mb-6 mt-4 space-y-2 text-[15px] ${dark ? "text-slate-200" : "text-slate-700"}`}>
                    {points.map((point) => (
                      <li key={point} className="flex items-center gap-2.5">
                        <Check className={`size-4 shrink-0 ${dark ? "text-[#8db4ff]" : "text-[#2563eb]"}`} aria-hidden="true" />
                        {point}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-auto">
                    <WorkspaceExplorer kind={kind} />
                  </div>
                </article>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}
