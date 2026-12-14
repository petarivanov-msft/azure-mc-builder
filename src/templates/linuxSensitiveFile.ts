/**
 * /etc/shadow and /etc/gshadow are root:shadow 0640 on Debian and Ubuntu but root:root 0000 on RHEL-family
 * systems and Azure Linux, so an exact owner/group/mode match is wrong somewhere. What matters for security is
 * that they are owned by root, readable by nobody beyond the shadow group, and not writable by anyone else.
 */
export const sensitiveFile = (path: string, code: string) => {
  const read = `if (-not (Get-Command stat -ErrorAction SilentlyContinue)) { $ok = $false; $why = 'stat is not available' } else { ` +
    `$info = @(stat -c '%a %U %G' ${path} 2>/dev/null); if ($info.Count -ne 1) { $ok = $false; $why = '${path} was not found' } else { ` +
    `$f = $info[0] -split ' '; $mode = [Convert]::ToInt32($f[0], 8); ` +
    `$ok = (($mode -band (-bnot 416)) -eq 0) -and ($f[1] -eq 'root') -and ($f[2] -in 'root', 'shadow'); ` +
    `$why = "${path} is $($f[0]) $($f[1]):$($f[2]); expected owner root, group root or shadow, mode 0640 or stricter" } }; `;
  return {
    TestScript: `${read}return $ok`,
    GetScript: `${read}return @{ Reasons = @([Reason]@{ Code = '${code}'; Phrase = $why }) }`,
    SetScript: `throw 'Audit only — fix ownership and mode manually: sudo chown root:shadow ${path}; sudo chmod 0640 ${path}'`,
  };
};
