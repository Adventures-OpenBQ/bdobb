// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import {expect,it} from "vitest";
import {nextPaint} from "./liveChartPaint";
const bar=(time:number,volume:number)=>({time,open:10,high:12,low:9,close:11,volume});
it("sends changed tail candles and volume, including volume-only revisions",()=>{
 const before=[bar(1,10),bar(2,20)];
 expect(nextPaint(before,[...before])).toBeNull();
 expect(nextPaint(before,[before[0],bar(2,25),bar(3,2)])).toEqual({kind:"update",bars:[bar(2,25),bar(3,2)]});
});
it("replaces history on corrections, eviction and clear",()=>{
 const before=[bar(1,10),bar(2,20)];
 for(const bars of [[bar(1,11),bar(2,20)],[bar(2,20)],[]])
   expect(nextPaint(before,bars)).toEqual({kind:"replace",bars});
});
