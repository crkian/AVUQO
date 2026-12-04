import test from 'node:test';
import assert from 'node:assert/strict';
import * as audit from '../lib/partners/destination-audit.ts';
const hosts=['www.tooled-up.com'];
test('extracts only an explicit merchant destination from the original validated supplier link',()=>{
 const original='https://www.awin1.com/cread.php?awinmid=496&awinaffid=3135746&ued=https%3A%2F%2Fwww.tooled-up.com%2Foffer%2F';
 assert.equal(audit.auditDestination(original,'approved_awin','496','3135746',hosts),'https://www.tooled-up.com/offer/');
 assert.equal(audit.auditDestination(original,'approved_awin','999','3135746',hosts),null);
 assert.equal(audit.auditDestination(original.replace('3135746','123'),'approved_awin','496','3135746',hosts),null);
 assert.equal(audit.auditDestination('https://www.awin1.com/pclick.php?m=496&a=3135746&p=123','approved_awin','496','3135746',hosts),null);
});
test('rejects destinations outside the merchant allowlist or nonstandard HTTPS credentials and ports',()=>{
 for(const url of ['https://evil.invalid/','https://www.tooled-up.com.evil.invalid/','https://user@www.tooled-up.com/','https://www.tooled-up.com:8443/','http://www.tooled-up.com/'])assert.equal(audit.auditDestination(url,'official',null,'3135746',hosts),null);
});
test('only explicit missing status is a broken link, not blocked or redirected responses',()=>{
 for(const status of [404,410])assert.equal(audit.destinationStatus(status),'broken');
 for(const status of [403,429,500,301,405])assert.equal(audit.destinationStatus(status),'inconclusive');
 assert.equal(audit.destinationStatus(200),'reachable');
});
