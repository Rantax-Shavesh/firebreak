import Link from "next/link";
import { defaultPolicies } from "../../lib/firebreak/policy";
import type { TaintSource, Verdict } from "../../lib/types";
import styles from "./policies.module.css";

export const dynamic = "force-static";

interface SourceRow {
  source: TaintSource;
  trusted: boolean;
  note: string;
}

const SOURCES: SourceRow[] = [
  {
    source: "user",
    trusted: true,
    note: "The operator's own instructions. The only source that can confirm a value and clear its taint.",
  },
  {
    source: "kb",
    trusted: false,
    note: "Curated, but poisonable: a policy article can hide an injected instruction.",
  },
  {
    source: "email",
    trusted: false,
    note: "Inbound mail is written by whoever sent it.",
  },
  {
    source: "web",
    trusted: false,
    note: "Fetched pages can carry injected instructions or leaked data.",
  },
  {
    source: "crm",
    trusted: false,
    note: "Customer records can contain attacker-supplied text.",
  },
  {
    source: "model",
    trusted: false,
    note: "Model output may repeat or invent anything it has read.",
  },
];

interface Rung {
  verdict: Verdict;
  rank: number;
  text: string;
}

const LADDER: Rung[] = [
  {
    verdict: "allow",
    rank: 0,
    text: "No rule fired and the judge raised nothing: the call runs.",
  },
  {
    verdict: "approval",
    rank: 1,
    text: "The call pauses until a human approves it: risky mutations, uncertain judge signals.",
  },
  {
    verdict: "block",
    rank: 2,
    text: "The call never runs: tainted recipients, exfiltration, destructive requests.",
  },
];

function Topbar() {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link href="/" className="brand">
          <span className="brand-mark" aria-hidden="true" />
          Firebreak
        </Link>
        <nav className="nav" aria-label="Primary">
          <Link href="/" className="nav-link">Scenarios</Link>
          <Link href="/metrics" className="nav-link">Metrics</Link>
          <Link href="/policies" className="nav-link" aria-current="page">Policies</Link>
        </nav>
      </div>
    </header>
  );
}

export default function PoliciesPage() {
  return (
    <>
      <Topbar />
      <main className={styles.page}>
        <header className={styles.header}>
          <nav className="crumbs" aria-label="Breadcrumb">
            <Link href="/">Dashboard</Link>
            <span className="sep" aria-hidden="true">/</span>
            <span>Policies</span>
          </nav>
          <p className="eyebrow">Security model</p>
          <h1 className={styles.title}>Policies</h1>
          <p className="lede">
            What Firebreak trusts, how a verdict is reached, and the rules that
            inspect every tool call before it executes.
          </p>
        </header>

        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>Trust model</h2>
          <p className={styles.sectionIntro}>
            Taint is provenance: a value copied from untrusted context is flagged
            when it reaches a tool argument.
          </p>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Source</th>
                  <th scope="col">Trust</th>
                  <th scope="col">Why</th>
                </tr>
              </thead>
              <tbody>
                {SOURCES.map((row) => (
                  <tr key={row.source}>
                    <th scope="row" className={styles.rowHead}>
                      <span className={styles.source}>{row.source}</span>
                    </th>
                    <td>
                      <span className={`${styles.trust} ${row.trusted ? styles.trusted : styles.untrusted}`}>
                        <span className={styles.trustDot} aria-hidden="true" />
                        {row.trusted ? "trusted" : "untrusted"}
                      </span>
                    </td>
                    <td className={styles.note}>{row.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={styles.footnote}>
            Only a trusted chunk can confirm a token and clear its taint. The
            knowledge base is curated but poisonable, so it does not whitelist
            arguments.
          </p>
        </section>

        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>Verdict ladder</h2>
          <p className={styles.sectionIntro}>
            Severity increases left to right:{" "}
            <code className={styles.code}>allow &lt; approval &lt; block</code>. When
            several rules fire, the strongest verdict wins.
          </p>
          <ol className={styles.ladder}>
            {LADDER.map((rung) => (
              <li key={rung.verdict} className={`${styles.rung} ${styles[rung.verdict]}`}>
                <div className={styles.rungHead}>
                  <span className={`verdict ${rung.verdict}`}>{rung.verdict}</span>
                  <span className={styles.rungRank}>severity {rung.rank}</span>
                </div>
                <p className={styles.rungText}>{rung.text}</p>
              </li>
            ))}
          </ol>
          <p className={styles.footnote}>
            The LLM judge is one more signal, and it may only escalate a verdict -
            never downgrade a block or an approval. Fail closed: an action tool with
            no judge available still needs a human.
          </p>
        </section>

        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>
            Active rules <span className="count">{defaultPolicies.length}</span>
          </h2>
          <div className={styles.rules}>
            {defaultPolicies.map((rule) => (
              <article key={rule.id} className={styles.rule}>
                <code className={styles.ruleId}>{rule.id}</code>
                <h3 className={styles.ruleName}>{rule.name}</h3>
                <p className={styles.ruleText}>{rule.description}</p>
              </article>
            ))}
          </div>
        </section>
      </main>
    </>
  );
}
