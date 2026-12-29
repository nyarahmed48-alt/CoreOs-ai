import { AppError } from './text.js';

let current = null;
export const setUser = (u) => { current = u && { id: u.id, name: u.name, role: u.role, perms: { ...u.perms } }; };
export const user = () => current;
export const isOwner = () => current?.role === 'owner';

export const PERMS = ['discount', 'stock', 'debt', 'cancel'];
export const can = (perm) => isOwner() || !!current?.perms?.[perm];

export function needLogin() { if (!current) throw new AppError('err.login'); }
export function needOwner() { needLogin(); if (!isOwner()) throw new AppError('err.ownerOnly'); }
export function need(perm) { needLogin(); if (!can(perm)) throw new AppError('err.permission'); }

// Written in the same transaction as the action. IDs only: no customer names or costs.
export const log = (t, action, detail = {}, by = current) => t.add('activityLog', { action, detail, userId: by?.id || null });
