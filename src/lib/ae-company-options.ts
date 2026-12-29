import { matchesClient, type DirectoryClient, type ClientType } from "./ae-client-directory";

export type CompanyLink = {
  user_id: string;
  org_id: string | null;
  org_name: string | null;
  org_kind: string | null;
};

export type CompanyOption = {
  id: string;
  name: string;
  clientId: string | null;
  members: DirectoryClient[];
};

export function companyOptions(clients: DirectoryClient[], links: CompanyLink[]): CompanyOption[] {
  const byUser = new Map(links.map(link => [link.user_id, link]));
  const groups = new Map<string, CompanyOption>();
  for (const client of clients) {
    if (!matchesClient(client, "", "all")) continue;
    const link = byUser.get(client.id);
    if (!link?.org_id || !link.org_name?.trim() || link.org_kind !== client.category) continue;
    const group: CompanyOption = groups.get(link.org_id) ?? {
      id: link.org_id, name: link.org_name.trim(), clientId: client.id, members: [],
    };
    if (!group.members.some(member => member.id === client.id)) group.members.push(client);
    if (group.members.length > 1) group.clientId = null;
    groups.set(group.id, group);
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, "en") || a.id.localeCompare(b.id));
}

export function matchesCompany(company: CompanyOption, query: string, type: ClientType | "all"): boolean {
  return company.members.some(member => matchesClient({ ...member, name: company.name }, query, type));
}
