/**
 * Remembers which tokens were used. This is the only state Countersign keeps.
 * Implementations must make `markSpent` atomic: two concurrent calls with the same id
 * must not both return true.
 */
export interface SpentTokenStore {
  /**
   * Records the token id as spent.
   * @param jti the token id
   * @param expiresAt Unix seconds after which the record may be deleted
   * @returns true if this call spent the token, false if it was already spent
   */
  markSpent(jti: string, expiresAt: number): Promise<boolean>;
  /** Deletes records that expired before `now` (Unix seconds). Returns how many were removed. */
  purgeExpired(now: number): Promise<number>;
}
