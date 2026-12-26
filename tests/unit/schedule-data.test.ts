import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gasScheduleSchema, siteScheduleSchema, toSiteSchedule } from '../../src/lib/schedule-data.ts';

const d = { from: '08:00', to: '20:00' };

test('графік таблиці → сайт: щодня, Пн–Пт, Пн–Сб', () => {
  assert.deepEqual(toSiteSchedule(Array(7).fill(d)), { days: 'mo-su', ...d });
  assert.equal(toSiteSchedule([d, d, d, d, d, null, null])?.days, 'mo-fr');
  assert.equal(toSiteSchedule([d, d, d, d, d, d, null])?.days, 'mo-sa');
});

test('графік, якого сайт не показує, → null: різні години, інші дні, порожньо', () => {
  assert.equal(toSiteSchedule([d, d, d, d, d, { from: '09:00', to: '15:00' }, null]), null);
  assert.equal(toSiteSchedule([null, d, d, d, d, d, d]), null);
  assert.equal(toSiteSchedule(Array(7).fill(null)), null);
});

test('контракт: рівно 7 днів, час HH:MM; файл сайту — початок раніше за кінець', () => {
  assert.ok(!gasScheduleSchema.safeParse([d]).success);
  assert.ok(!gasScheduleSchema.safeParse(Array(7).fill({ from: '8:00', to: '20:00' })).success);
  assert.ok(!siteScheduleSchema.safeParse({ days: 'mo-su', from: '20:00', to: '08:00' }).success);
});
