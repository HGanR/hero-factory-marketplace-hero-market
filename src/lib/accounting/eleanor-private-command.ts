/** Allow only bounded, predefined intake commands; not a PII detector. */
export function privateEleanorCommand(message: string): string | null {
  const command = message.trim().replace(/\s+/g, " ");
  const allowed = /^(?:(?:set entity to )?(?:individual|sole proprietor|single member llc|partnership|s-corp|c-corp|trust|estate|nonprofit)|(?:tax year )?20\d{2}|cash(?: basis)?|accrual(?: basis)?|unknown|help|missing documents|quarterly(?: q[1-4])?|handoff summary|probable forms|what next|ledger review|(?:yes|no) (?:employees|contractors|payroll service|loans|mileage|home office|inventory|bank accounts|credit cards|payment processors))\??$/i;
  return command.length <= 80 && allowed.test(command) ? command : null;
}
