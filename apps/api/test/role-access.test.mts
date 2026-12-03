import test from 'node:test';
import assert from 'node:assert/strict';
import { Role } from '@prisma/client';
import { canApplyForRole, canSelectRole, hasRoleAccess, isAppRole } from '../src/role-access.ts';

test('a multi-role account must select the matching role context for features',()=>{
  const roles=[Role.CUSTOMER,Role.RIDER];
  assert.equal(hasRoleAccess(roles,Role.CUSTOMER,Role.CUSTOMER),true);
  assert.equal(hasRoleAccess(roles,Role.RIDER,Role.RIDER),true);
  assert.equal(hasRoleAccess(roles,Role.RIDER,Role.CUSTOMER),false);
  assert.equal(hasRoleAccess(roles,Role.CUSTOMER,Role.RIDER),false);
});

test('a customer can authenticate to apply for vendor or rider access without that role permission',()=>{
  const roles=[Role.CUSTOMER];
  assert.equal(canSelectRole(roles,Role.RIDER),true);
  assert.equal(canApplyForRole(roles,Role.RIDER),true);
  assert.equal(hasRoleAccess(roles,Role.RIDER,Role.RIDER),false);
  assert.equal(canApplyForRole([Role.CUSTOMER,Role.RIDER],Role.RIDER),false);
});

test('accounts cannot select roles they do not have or apply to from the customer profile',()=>{
  const roles=[Role.RIDER];
  assert.equal(canSelectRole(roles,Role.CUSTOMER),false);
  assert.equal(canSelectRole(roles,Role.VENDOR),false);
  assert.equal(canApplyForRole(roles,Role.VENDOR),false);
  assert.equal(isAppRole(Role.RIDER),true);
  assert.equal(isAppRole(Role.ADMIN),false);
});
