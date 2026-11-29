import test from 'node:test';
import assert from 'node:assert/strict';
import { PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { NONE, changeSummary, isSafeRole, roleChanges, rolePickId } from '../src/services/rolePicker.js';

test('picking replaces only the roles offered by that menu', () => {
  assert.deepEqual(roleChanges(['a', 'b', 'c', NONE], ['b'], ['a', 'x']), { add: ['b'], remove: ['a'] });
  assert.deepEqual(roleChanges(['a', 'b', NONE], ['a', 'b'], ['a']), { add: ['b'], remove: [] });
});

test('none clears the menu, values not offered are ignored', () => {
  assert.deepEqual(roleChanges(['a', 'b', NONE], [NONE, 'a'], ['a', 'b', 'x']), { add: [], remove: ['a', 'b'] });
  assert.deepEqual(roleChanges(['a', NONE], ['zzz'], []), { add: [], remove: [] });
});

test('staff-power, managed, @everyone and too-high roles are never self-assigned', () => {
  const role = (over) => ({ id: 'r', guild: { id: 'g' }, managed: false, position: 3, permissions: new PermissionsBitField(0n), ...over });
  assert.ok(isSafeRole(role(), 10));
  assert.ok(!isSafeRole(role({ managed: true }), 10));
  assert.ok(!isSafeRole(role({ id: 'g' }), 10));
  assert.ok(!isSafeRole(role({ position: 10 }), 10));
  assert.ok(!isSafeRole(role({ permissions: new PermissionsBitField(PermissionFlagsBits.Administrator) }), 10));
  assert.ok(!isSafeRole(role({ permissions: new PermissionsBitField(PermissionFlagsBits.ManageRoles) }), 10));
  assert.ok(!isSafeRole(undefined, 10));
});

test('summary and ids', () => {
  const roles = new Map([['a', { name: 'Emerald' }], ['b', { name: 'Rose' }]]);
  assert.equal(changeSummary(roles, { add: ['a'], remove: ['b'] }), '✅ Added: Emerald · Removed: Rose');
  assert.match(changeSummary(roles, { add: [], remove: [] }), /No change/);
  assert.equal(rolePickId('colors'), 'rolepick:colors');
});
