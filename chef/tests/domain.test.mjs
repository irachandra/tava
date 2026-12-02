import {test} from 'node:test';
import assert from 'node:assert/strict';
import {quote, cancellationCharge, allergenConflicts, dietGaps, eligibility, localToUtc, hoursUntil, groceryTrueUp, isoDate, AppError} from '../public/domain.mjs';

test('quote: labor from chef rate x tier hours (+1h shopping), 15% fee, reliability, grocery deposit', () => {
  const q = quote({tier: 'meal_prep', groceryMode: 'chef_shops', people: 4, hourlyRate: 5200, reliability: true});
  assert.equal(q.minutes, 300);
  assert.equal(q.labor, 26000);
  assert.equal(q.fee, 3900);
  assert.equal(q.reliabilityFee, 2000);
  assert.equal(q.groceryDeposit, 18000);
  assert.equal(q.total, 49900);
  const own = quote({tier: 'prep', groceryMode: 'household_provides', people: 2, hourlyRate: 4000, reliability: false});
  assert.deepEqual([own.minutes, own.labor, own.fee, own.reliabilityFee, own.groceryDeposit, own.total], [120, 8000, 1200, 0, 0, 9200]);
  assert.throws(() => quote({tier: 'nope', groceryMode: 'chef_shops', people: 2, hourlyRate: 4000}), AppError);
  assert.throws(() => quote({tier: 'prep', groceryMode: 'chef_shops', people: 0, hourlyRate: 4000}), AppError);
});

test('cancellation policy: free at 48h+, half labor 24-48h, full labor under 24h', () => {
  const v = {date: '2027-03-10', start_min: 600, labor: 20000, grocery_deposit: 9000, grocery_actual: 0};
  const at = h => localToUtc('2027-03-10', 600) - h * 3600e3;
  assert.equal(cancellationCharge(v, at(49)).labor, 0);
  assert.equal(cancellationCharge(v, at(30)).labor, 10000);
  assert.equal(cancellationCharge(v, at(5)).labor, 20000);
  assert.equal(cancellationCharge({...v, grocery_actual: 7000}, at(5)).groceries, 7000);
});

test('allergens are a hard conflict; diets are a soft gap', () => {
  const dishes = [{name: 'Suya', allergens: ['peanuts'], tags: ['gluten-free']}, {name: 'Stew', allergens: [], tags: ['vegan', 'gluten-free']}];
  assert.deepEqual(allergenConflicts(dishes, ['peanuts', 'milk']), [{dish: 'Suya', allergen: 'peanuts'}]);
  assert.deepEqual(dietGaps(dishes, ['vegan']), ['Suya']);
});

test('eligibility filters on area, tier, allergy training and diet', () => {
  const chef = {status: 'active', neighborhoods: ['noe-valley'], tiers: ['meal_prep'], allergy_safe: ['peanuts'], diets: ['vegetarian']};
  assert.ok(eligibility(chef, {neighborhood: 'noe-valley', tier: 'meal_prep', allergies: ['peanuts'], diets: ['vegetarian']}).ok);
  assert.ok(!eligibility(chef, {neighborhood: 'glen-park', tier: 'meal_prep'}).ok);
  assert.ok(!eligibility(chef, {neighborhood: 'noe-valley', tier: 'event'}).ok);
  assert.match(eligibility(chef, {neighborhood: 'noe-valley', tier: 'meal_prep', allergies: ['sesame']}).reasons[0], /sesame/);
  assert.ok(!eligibility(chef, {neighborhood: 'noe-valley', tier: 'meal_prep', diets: ['vegan']}).ok);
});

test('San Francisco local time converts correctly across daylight saving changes', () => {
  assert.equal(new Date(localToUtc('2027-01-15', 600)).toISOString(), '2027-01-15T18:00:00.000Z'); // PST
  assert.equal(new Date(localToUtc('2027-07-15', 600)).toISOString(), '2027-07-15T17:00:00.000Z'); // PDT
  assert.equal(new Date(localToUtc('2027-03-14', 180)).toISOString(), '2027-03-14T10:00:00.000Z'); // after spring-forward
  assert.equal(hoursUntil('2027-01-15', 600, Date.parse('2027-01-15T08:00:00Z')), 10);
});

test('grocery true-up and date validation', () => {
  assert.equal(groceryTrueUp(18000, 17125), -875);
  assert.equal(groceryTrueUp(18000, 19000), 1000);
  assert.throws(() => isoDate('2027-02-30'), AppError);
  assert.equal(isoDate('2027-02-28'), '2027-02-28');
});
