# Evidence for pilot-release-package.md (section 4)
Local throwaway Postgres with the full application schema and the fictional seed (never the pilot):
- `before` = today's schema;
- `after` = migrations 0, 0b and company branding from #62 `f38f9c6` and #74 `0b4b922`.

| File | Contents |
|---|---|
| `read-rel_before.txt`, `read-rel_after.txt` | Client finance read matrix by account |
| `write-rel_w.txt` | Finance write and grant tests, after (identical to the recorded approved results) |
| `pay-rel_before.txt`, `pay-rel_after.txt` | Crew pay and roster notes, and the payroll grant lifecycle (the "after" run includes grant scenarios) |
| `branding.txt` | Company branding isolation, applied after 0/0b: 52/52 |
| `rpccompat-*.txt` | Every app `rpc(...)` call against each schema. The 13 failures on main are checker false positives (keys built by spreading objects). |

Scripts:
- `readmatrix.sh`, `writetests.sh`, `paytests.sh` and `rpccompat.py` are in `tests/fullschema/` (#49);
- the branding script is in #74.
