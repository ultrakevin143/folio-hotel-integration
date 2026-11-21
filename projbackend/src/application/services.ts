import type { Dependencies } from "./ports.js";
import { AccountService, type VerificationMailer } from "./account-service.js";
import { AuthService } from "./auth-service.js";
import { ImportService } from "./import-service.js";
import { GovernanceService } from "./governance-service.js";
import { ReportService } from "./report-service.js";

export function createServices(dependencies: Dependencies, maxAgeHours?: number, mailer?: VerificationMailer) {
  return {
    accounts: new AccountService(dependencies, mailer ?? { send: async () => { throw new Error("Email is not configured."); } }),
    auth: new AuthService(dependencies), imports: new ImportService(dependencies),
    governance: new GovernanceService(dependencies), reports: new ReportService(dependencies, maxAgeHours),
    health: () => dependencies.store.health(),
  };
}
export type Services = ReturnType<typeof createServices>;
