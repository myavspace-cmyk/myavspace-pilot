import { notFound } from "next/navigation";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { featureOn } from "@/lib/flags";
import { AE_PERMISSIONS } from "@/lib/account-executive";
import { CLIENT_TYPES, clientType, clientQuery, matchesClient, clientPage } from "@/lib/ae-client-directory";
import { companyOptions, matchesCompany, type CompanyLink } from "@/lib/ae-company-options";
import styles from "./client-directory.module.css";
import { assignAeClient, saveAeStaff } from "./actions";
type Staff = { id: string; name: string; email: string; active: boolean; permissions: string[]; clients: string[] };
type Client = { id: string; name: string; email: string; category: string };
export default async function AccountExecutives({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (!featureOn("account_executives")) notFound();
  const s = await requireUser();
  const sp = await searchParams;
  const { data, error } = await s.supabase.rpc("ae_admin_directory");
  const d = data as { staff: Staff[]; clients: Client[] } | null;
  const staff = d?.staff.find(p => p.id === sp.staff);
  const query = clientQuery(sp.client_q);
  const type = clientType(sp.client_type);
  const assignedIds = new Set(staff?.clients ?? []);
  const clients = [...(d?.clients ?? [])].sort((a, b) =>
    a.name.localeCompare(b.name, "en") || a.email.localeCompare(b.email, "en") || a.id.localeCompare(b.id));
  // Read only the organization fields from the existing guarded admin RPC.
  const companyLinks: CompanyLink[] = [];
  let companyError = false;
  if (!error && staff) {
    const eligibleIds = clients.filter(c => matchesClient(c, "", "all")).map(c => c.id);
    for (let offset = 0; offset < eligibleIds.length; offset += 250) {
      const { data: rows, error: lookupError } = await s.supabase.rpc("admin_accounts")
        .select("user_id,org_id,org_name,org_kind").in("user_id", eligibleIds.slice(offset, offset + 250));
      if (lookupError || !rows) { companyError = true; break; }
      companyLinks.push(...rows as CompanyLink[]);
    }
  }
  const companies = companyError ? [] : companyOptions(clients, companyLinks);
  const companyByClient = new Map(companies.flatMap(c => c.members.map(m => [m.id, c.name] as const)));
  const byId = new Map(clients.map(c => [c.id, c]));
  const assigned = (staff?.clients ?? []).map(id => byId.get(id) ?? {
    id, name: "Unavailable account", email: "", category: "",
  }).sort((a, b) => (companyByClient.get(a.id) ?? a.name).localeCompare(companyByClient.get(b.id) ?? b.name, "en") || a.id.localeCompare(b.id));
  const assignedPage = clientPage(assigned.filter(c =>
    (!query && type === "all") || matchesClient({ ...c, name: companyByClient.get(c.id) ?? c.name }, query, type)), sp.assigned_page);
  const availablePage = clientPage(companies.filter(c =>
    c.members.some(m => !assignedIds.has(m.id)) && matchesCompany(c, query, type)), sp.available_page);
  const otherClients = clients.filter(c => !assignedIds.has(c.id) && !matchesClient(c, "", "all"));
  function directoryUrl(assignedNumber: number, availableNumber: number) {
    const params = new URLSearchParams();
    if (staff) params.set("staff", staff.id);
    if (query) params.set("client_q", query);
    if (type !== "all") params.set("client_type", type);
    if (assignedNumber > 1) params.set("assigned_page", String(assignedNumber));
    if (availableNumber > 1) params.set("available_page", String(availableNumber));
    return "/admin/account-executives?" + params.toString();
  }
  return <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/account-executives" title="Account Executives">
    <div className="head"><div><h1>Account Executives</h1><p className="sub">Approve internal staff access and assign client accounts.</p></div><a className="btn" href="/admin/commissions">Sales commissions</a></div>
    <Flash msg={sp.msg} err={sp.err} />
    {error || !d ? <div className="empty">Only verified Super Admins can manage Account Executives.</div> : <>
      <section className="box sec"><form method="get" className="form">
        <label className="f">Approved internal staff<select name="staff" defaultValue={staff?.id ?? ""} required>
          <option value="">Choose staff</option>{d.staff.map(p => <option key={p.id} value={p.id}>{p.name} ({p.email}){p.id === s.user.id ? " · Myself" : ""}</option>)}
        </select></label><button className="btn">Open staff member</button>
      </form></section>
      {staff && <><section className="box sec"><h2>{staff.name}</h2><form action={saveAeStaff} className="form">
        <input type="hidden" name="staff" value={staff.id} />
        <label className="row full"><input type="checkbox" name="active" defaultChecked={staff.active} /> Enable Account Executive access</label>
        <fieldset className="full"><legend>Permissions</legend>{Object.entries(AE_PERMISSIONS).map(([key, label]) =>
          <label key={key} className="row"><input type="checkbox" name="permission" value={key} defaultChecked={staff.permissions.includes(key)} /> {label}</label>)}</fieldset>
        <p className="small mut full">Editing permissions require View assigned accounts. Saving requires a recent Super Admin sign-in.</p>
        <button className="btn pri">Save permissions</button>
      </form></section>
      <section className={`box sec ${styles.directory}`}><h2>Assigned client accounts</h2>
        <form method="get" className={`form ${styles.form}`}>
          <input type="hidden" name="staff" value={staff.id} />
          <label className="f">Search client accounts<input name="client_q" type="search" maxLength={120}
            defaultValue={query} placeholder="Company name, name or email" /></label>
          <label className="f">Account type<select name="client_type" defaultValue={type}>
            <option value="all">All three account types</option>
            {Object.entries(CLIENT_TYPES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          <div className={`row full ${styles.actions}`}><button className="btn">Search</button>
            <a className="btn" href={"/admin/account-executives?staff=" + encodeURIComponent(staff.id)}>Clear search</a></div>
        </form>
        <div className={styles.group}><h3>Currently assigned</h3>
        {assignedPage.items.length ? assignedPage.items.map(c => <form key={c.id} action={assignAeClient} className="row">
          <input type="hidden" name="staff" value={staff.id} /><input type="hidden" name="client" value={c.id} />
          <input type="hidden" name="assigned" value="0" />
          <span>{matchesClient(c, "", "all") ? companyByClient.get(c.id) ?? "Company name unavailable" : c.name}</span>
          <button className="btn sm">Remove</button>
        </form>) : <p className="mut">{query || type !== "all" ? "No matching assigned accounts." : "No accounts assigned."}</p>}
        {assignedPage.pages > 1 && <nav className="row" aria-label="Assigned account pages">
          {assignedPage.page > 1 && <a className="btn sm" href={directoryUrl(assignedPage.page - 1, availablePage.page)}>Previous</a>}
          <span className="small">Page {assignedPage.page} of {assignedPage.pages}</span>
          {assignedPage.page < assignedPage.pages && <a className="btn sm" href={directoryUrl(assignedPage.page + 1, availablePage.page)}>Next</a>}
        </nav>}
        </div><div className={styles.group}><h3>Assign a client account</h3>
        <form action={assignAeClient} className={`form ${styles.form}`}>
          <input type="hidden" name="staff" value={staff.id} /><input type="hidden" name="assigned" value="1" />
          <label className="f">Matching client accounts<select name="client" required defaultValue="">
            <option value="">Choose account</option>
            {availablePage.items.map(c => <option key={c.id} value={c.clientId ?? ""} disabled={!c.clientId}>{c.name}</option>)}
          </select></label>
          <button className="btn" disabled={!availablePage.items.some(c => c.clientId)}>Assign account</button>
        </form>
        {companyError && <p className="mut">Company names could not be loaded. Try again.</p>}
        {!companyError && !availablePage.total && <p className="mut">No matching accounts available to assign.</p>}
        {availablePage.items.some(c => !c.clientId) && <p className="mut">Companies with multiple eligible accounts cannot be assigned from this picker.</p>}
        {availablePage.pages > 1 && <nav className="row" aria-label="Available account pages">
          {availablePage.page > 1 && <a className="btn sm" href={directoryUrl(assignedPage.page, availablePage.page - 1)}>Previous</a>}
          <span className="small">Page {availablePage.page} of {availablePage.pages}</span>
          {availablePage.page < availablePage.pages && <a className="btn sm" href={directoryUrl(assignedPage.page, availablePage.page + 1)}>Next</a>}
        </nav>}
        </div>{otherClients.length > 0 && <details className="acct sec"><summary className="acct-sum">Other account types</summary>
          <form action={assignAeClient} className="form">
            <input type="hidden" name="staff" value={staff.id} /><input type="hidden" name="assigned" value="1" />
            <label className="f">Other client account<select name="client" required defaultValue=""><option value="">Choose account</option>
              {otherClients.map(c => <option key={c.id} value={c.id}>{c.name} · {c.category} · {c.email}</option>)}
            </select></label><button className="btn">Assign account</button>
          </form>
        </details>}
      </section></>}
    </>}
  </Shell>;
}

