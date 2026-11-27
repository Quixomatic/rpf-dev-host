import * as React from 'react';
import { useAmbStatus, usePortalUtils, useRecordWatch, useUser } from '@portal/runtime';

/**
 * Contract fixture for record watch, on `window.__RPC__.watch[<name>]`. Two modes (options):
 *
 *   - `{ name, pref: true }`: the user's own preference `x_312987_portal.contract.ping`. AMB refuses watching
 *     sys_user_preference ("403 … create_denied"), so this is the denied case: status must be 'denied';
 *   - `{ name, table, sysId, field }`: one test record. `ping()` appends " (rpc)" to the field through the
 *     same-origin Table API (usePortalUtils().fetchJson) and then writes the original value back, so the record ends
 *     as it was and the watch sees two changes.
 */
const PREF = 'x_312987_portal.contract.ping';

export default function Watch({
    options,
}: {
    options: { name?: string; pref?: boolean; table?: string; sysId?: string; field?: string };
}) {
    const o = options || {};
    const name = String(o.name || 'watch');
    const user = useUser();
    const utils = usePortalUtils();
    const table = o.pref ? 'sys_user_preference' : String(o.table || '');
    const query = o.pref ? `name=${PREF}^user=${user.sysId}` : `sys_id=${o.sysId || ''}`;
    const events = React.useRef<{ action: string; operation: string; changes: string[] }[]>([]);
    const w = useRecordWatch(table, query, (e) => {
        events.current.push({ action: e.action, operation: e.operation, changes: e.changes.slice().sort() });
    });
    const amb = useAmbStatus();
    const ref = React.useRef({ utils, user, o });
    ref.current = { utils, user, o };
    const win = window as any;
    win.__RPC__ = win.__RPC__ || {};
    win.__RPC__.watch = win.__RPC__.watch || {};
    win.__RPC__.watch[name] = {
        status: w.status,
        connection: w.connection,
        amb: amb.connection,
        channel: w.channel,
        events: events.current.slice(),
        /** Writes the watched record (and restores it in record mode). */
        ping: async () => {
            const { utils: u, user: me, o: opts } = ref.current;
            const h = u.getHeaders();
            if (opts.pref) {
                const base = '/api/now/table/sys_user_preference';
                const q = encodeURIComponent(`name=${PREF}^user=${me.sysId}`);
                const found: any = await u.fetchJson(
                    `${base}?sysparm_query=${q}&sysparm_fields=sys_id&sysparm_limit=1`
                );
                const rows = found && found.result ? found.result : [];
                const body = JSON.stringify({ name: PREF, user: me.sysId, value: String(Date.now()), type: 'string' });
                if (rows.length) await u.fetchJson(`${base}/${rows[0].sys_id}`, { method: 'PATCH', body, headers: h });
                else await u.fetchJson(base, { method: 'POST', body, headers: h });
                return true;
            }
            const url = `/api/now/table/${opts.table}/${opts.sysId}`;
            const got: any = await u.fetchJson(`${url}?sysparm_fields=${opts.field}`);
            const original = String((got && got.result && got.result[opts.field as string]) || '');
            const patch = (v: string) =>
                u.fetchJson(url, { method: 'PATCH', headers: h, body: JSON.stringify({ [opts.field as string]: v }) });
            await patch(original + ' (rpc)');
            await new Promise((r) => setTimeout(r, 1500));
            await patch(original);
            return true;
        },
    };
    return (
        <div data-rpc-watch={name} data-status={w.status} className="p-2 text-xs">
            watch {name}: {w.status} / {amb.connection}
        </div>
    );
}
