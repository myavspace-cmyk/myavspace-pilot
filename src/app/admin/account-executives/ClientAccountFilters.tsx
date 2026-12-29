"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { CLIENT_TYPES, clientFilterUrl, clientType, type ClientType } from "@/lib/ae-client-directory";

export default function ClientAccountFilters({ staffId, query, type, className }: {
  staffId: string;
  query: string;
  type: ClientType | "all";
  className: string;
}) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const accountType = useRef<HTMLSelectElement>(null);
  const timer = useRef<number | null>(null);

  function cancelPending() {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  }

  function applyFilters() {
    cancelPending();
    if (!form.current) return;
    const data = new FormData(form.current);
    const url = clientFilterUrl(staffId, String(data.get("client_q") ?? ""), String(data.get("client_type") ?? "all"));
    if (window.location.pathname + window.location.search !== url) router.replace(url, { scroll: false });
  }

  useEffect(() => {
    function restoreFilters() {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
      const params = new URLSearchParams(window.location.search);
      if (search.current) search.current.value = params.get("client_q") ?? "";
      if (accountType.current) accountType.current.value = clientType(params.get("client_type") ?? undefined);
    }
    window.addEventListener("popstate", restoreFilters);
    return () => {
      window.removeEventListener("popstate", restoreFilters);
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  return <form ref={form} method="get" action="/admin/account-executives" className={className}
    onSubmit={event => { event.preventDefault(); applyFilters(); }}>
    <input type="hidden" name="staff" value={staffId} />
    <label className="f">Search client accounts<input ref={search} name="client_q" type="search" maxLength={120}
      defaultValue={query} placeholder="Company name, name or email"
      onChange={() => {
        cancelPending();
        timer.current = window.setTimeout(applyFilters, 500);
      }} /></label>
    <label className="f">Account type<select ref={accountType} name="client_type" defaultValue={type} onChange={applyFilters}>
      <option value="all">All three account types</option>
      {Object.entries(CLIENT_TYPES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select></label>
  </form>;
}
