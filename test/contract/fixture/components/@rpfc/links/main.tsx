import * as React from 'react';
import { Link } from '@portal/runtime';

/**
 * Contract fixture: one <Link> per documented prop combination, each tagged `data-rpc-link="<case>"`, so the suite
 * reads the rendered hrefs and clicks them on both hosts.
 * @returns the link list
 */
export default function Links() {
    return (
        <nav aria-label="Contract links" className="flex flex-wrap gap-2 p-2 text-xs">
            <Link data-rpc-link="loc" to="loc/42">
                loc 42
            </Link>
            <Link data-rpc-link="record" to="loc/7" table="incident" sysId="abc" view="ess">
                record
            </Link>
            <Link data-rpc-link="q" to="home" q={{ a: '1', b: 'two words' }}>
                q
            </Link>
            <Link data-rpc-link="panel" panel="info" panelArgs={{ x: '1' }}>
                panel
            </Link>
            <Link data-rpc-link="to-panels" to="panels">
                panels page
            </Link>
            <Link data-rpc-link="panel-none" to="panels" panel={false}>
                panels page, no default
            </Link>
            <Link data-rpc-link="replace" to="loc/9" replace>
                replace
            </Link>
            <Link data-rpc-link="titled" to="loc/5" title="Five">
                titled
            </Link>
            <Link data-rpc-link="home" to="">
                home
            </Link>
            <Link data-rpc-link="cross" to="home" portalSlug="sp">
                cross portal
            </Link>
            <Link data-rpc-link="batch" to="batch">
                batch
            </Link>
        </nav>
    );
}
