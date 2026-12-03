import { Role } from '@prisma/client';

export type AppRole=Extract<Role,'CUSTOMER'|'VENDOR'|'RIDER'>;

export function isAppRole(role:Role):role is AppRole {
  return role===Role.CUSTOMER||role===Role.VENDOR||role===Role.RIDER;
}

export function canSelectRole(roles:Role[],role:Role) {
  return roles.includes(role)||((role===Role.VENDOR||role===Role.RIDER)&&roles.includes(Role.CUSTOMER));
}

export function canApplyForRole(roles:Role[],role:Role) {
  return (role===Role.VENDOR||role===Role.RIDER)&&roles.includes(Role.CUSTOMER)&&!roles.includes(role);
}

export function hasRoleAccess(roles:Role[],activeRole:Role,requiredRole:Role) {
  return activeRole===requiredRole&&roles.includes(requiredRole);
}
