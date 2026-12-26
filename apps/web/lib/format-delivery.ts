/** Display helper: stored over is 1-indexed; scoreboard oversDisplay uses 0.1 for the first legal ball. */
export function formatDeliveryOverBall(over: number, ball: number): string {
  return `${Math.max(0, over - 1)}.${ball}`;
}
