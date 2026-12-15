// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import {useMemo, useState, type ReactNode} from 'react';
import type {DashboardCard} from '../../lib/types';
import {RUNTIME_PARAM_LIMITS} from '../../lib/tableExecution/runtimeParams';
import {groupFor} from '../../lib/paramGroups';
import {useDashboardStore} from '../../stores/dashboardStore';
import {GroupLink} from '../GroupLink';

type Member = {key:string; label:string; value:unknown};
type PageGroup = {link:ReactNode; index?:number; select?:(index:number)=>void; message?:string};

/** A chart has one active page. Pivot groups transport native field values as unquoted text. */
export function useChartPageGroup(
    dashboardId:string, card:DashboardCard, field:string|undefined, members:Member[],
    viewer:boolean, enabled:boolean, localIndex=0,
):PageGroup {
    const dashboard = useDashboardStore(s=>field ? s.dashboards.find(d=>d.id===dashboardId) : undefined);
    const [override,setOverride] = useState<{scope:string; key:string}>();
    const [failure,setFailure] = useState<string>();
    const {values, safe} = useMemo(()=>{
        const values = members.map(m=>String(m.value));
        // A comma is also the pivot set separator. Never publish a page that
        // could select multiple members or collapse two typed values into one.
        const encoder = new TextEncoder();
        const safe = members.every((m,i)=>m.value!=null && values[i] && !values[i].includes(',') &&
            encoder.encode(values[i]).length<=RUNTIME_PARAM_LIMITS.valueBytes) &&
            new Set(values).size===members.length;
        return {values,safe};
    },[members]);
    if (!field || !dashboard || dashboard.groupsDisabled || !members.length) return {link:null};

    const paramName = 'chart:page:'+field;
    const group = groupFor(card,dashboard.groups,paramName);
    const index = safe && group?.groupType===field ? values.indexOf(group.value) : -1;
    const link = !enabled || viewer ? null : safe ?
        <GroupLink card={card} param={{paramName,groupType:field,label:'Page'}} groups={dashboard.groups}
            groupsDisabled={false} value={values[index] ?? values[localIndex] ?? values[0]} /> :
        group ? <button type="button" onClick={()=>void useDashboardStore.getState().leaveGroup(card.id,paramName)
            .catch(()=>setFailure(group.id))}>Unlink Page</button> : null;
    if (!group) return {link};
    const scope = JSON.stringify([dashboardId,card.id,field,group.id,group.value]);
    if (viewer) {
        const active = override?.scope===scope ? members.findIndex(m=>m.key===override.key) : index;
        return {link,index:active,select:i=>{if(members[i])setOverride({scope,key:members[i].key});},
            message:active<0 ? 'No matching shared page. Choose a page for this session.' : undefined};
    }
    if (!safe || group.groupType!==field) return {link,index:-1,message:'Incompatible shared page. Unlink the Page group.'};

    const select = (i:number) => {
        if (!enabled || !members[i] || i===index) return;
        const state = useDashboardStore.getState();
        const owner = state.dashboards.find(d=>d.id===dashboardId);
        const latest = owner?.tabs.flatMap(t=>t.cards).find(c=>c.id===card.id);
        if (!owner || !latest || state.viewer || owner.groupsDisabled || groupFor(latest,owner.groups,paramName)!==group) return;
        setFailure(undefined);
        void state.applyCardParams(card.id,{cardParams:latest.params,groupEdits:[{groupId:group.id,value:values[i]}]})
            .catch(()=>setFailure(group.id));
    };
    return {link,index,select,message:failure===group.id ? 'Could not save shared page.' :
        index<0 ? 'Choose one available page to update the shared group.' : undefined};
}
