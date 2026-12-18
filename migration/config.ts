// migration/config.ts — reads the migration settings from the environment.
import type { MigrationConfig } from "./transform";

/** HOUSEHOLDS=Name=email,email;Name=email,email */
export function parseHouseholds(raw: string | undefined): MigrationConfig["households"] {
    return (raw ?? "")
        .split(";")
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => {
            const [name, emails = ""] = part.split("=");
            return { name: name.trim(), emails: emails.split(",").map((e) => e.trim()).filter(Boolean) };
        });
}

export function configFromEnv(env: NodeJS.ProcessEnv = process.env): MigrationConfig {
    return {
        households: parseHouseholds(env.HOUSEHOLDS),
        adminEmails: (env.ADMIN_EMAILS ?? "").split(",").map((e) => e.trim()).filter(Boolean),
    };
}
