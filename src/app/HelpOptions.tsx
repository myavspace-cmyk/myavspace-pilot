import Link from "next/link";

// The shared entry point keeps existing help, support and suggestion workflows intact.
export default function HelpOptions({ suggestionsOn }: { suggestionsOn: boolean }) {
  const options = [
    { href: "#help-guides", title: "Help", description: "Read guides, FAQs and resources to learn how to use MyAVSpace.", action: "Browse help guides" },
    { href: "/support", title: "Support", description: "Contact the MyAVSpace team about a problem, report, dispute or appeal. Track replies to your requests.", action: "Open support" },
    ...(suggestionsOn ? [{ href: "/suggest", title: "Suggest a Change", description: "Share an idea for improving MyAVSpace, vote on ideas and follow their review.", action: "View suggestions" }] : []),
  ];
  return <nav className="grid g3 sec" aria-label="Help and support options">
    {options.map(({ href, title, description, action }) => <div className="box" key={href}>
      <h2 style={{ marginTop: 0 }}>{title}</h2>
      <p className="small mut">{description}</p>
      <Link className="btn" href={href}>{action}</Link>
    </div>)}
  </nav>;
}
