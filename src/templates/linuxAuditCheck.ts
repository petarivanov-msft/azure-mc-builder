export function auditCheck(read: string, code: string, set: string) {
  return {
    TestScript: `${read} return $ok`,
    GetScript: `${read} return @{ Reasons = @([Reason]@{ Code = '${code}'; Phrase = $why }) }`,
    SetScript: set,
  };
}
