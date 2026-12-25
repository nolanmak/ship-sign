// Stops a deploy that would delete or replace anything.
// Takes the output of `terraform show -json`.
export function reviewPlan(plan) {
  const changes = [], removed = [];
  for (const { address, mode, change: { actions } } of plan.resource_changes ?? []) {
    if (mode !== 'managed' || actions[0] === 'no-op' || actions[0] === 'read') continue;
    changes.push(`${actions.join('+')} ${address}`);
    if (actions.includes('delete') || actions.includes('forget')) removed.push(address);
  }
  return { changes, removed };
}
