import { read } from "read";
import process from "node:process";
import { parseArgs, ParseArgsOptionsConfig } from "node:util";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { hashPassword } from "@discontent/auth/password";
import {
  NEW_ACCOUNT_ROUNDS,
  accountEmail,
  createAccount,
  findAccount,
} from "../controller/account/accounts";
import { passwordProblems } from "../src/users/passwordRules";

interface UserInput {
  email: string;
  password: string;
}

const options: ParseArgsOptionsConfig = {
  email: {
    type: "string",
    short: "e",
  },
  password: {
    type: "string",
    short: "p",
  },
  help: {
    type: "boolean",
    short: "h",
  },
} as const;

async function getInput(): Promise<UserInput> {
  const { values } = parseArgs({ options });
  const typedValues = values as {
    email?: string;
    password?: string;
    help?: boolean;
  };

  if (typedValues.help) {
    console.log(`
Usage: node create-user.ts [options]

Options:
  -e, --email <email>       User email address
  -p, --password <password> User password
  -h, --help               Show this help message

Examples:
  node create-user.ts
  node create-user.ts --email user@example.com
  node create-user.ts -e user@example.com -p mypassword
    `);
    process.exit(0);
  }

  if (typedValues.password && !typedValues.email) {
    throw new Error(
      "Email is required when password is provided via command line",
    );
  }

  let email = typedValues.email;
  if (!email) {
    email = await read<string>({ prompt: "Enter an email: " });
  }

  email = accountEmail(email);

  // Asked before the password is typed; `createAccount` asks again.
  if (await findAccount(getContentDirectory(), email)) {
    throw new Error(`User with email ${email} already exists`);
  }

  let password = typedValues.password;
  if (!password) {
    password = await read<string>({
      prompt: "Enter a password: ",
      silent: true,
      replace: "*",
    });
  }

  if (!password?.trim()) {
    throw new Error("Password is required");
  }

  const problems = passwordProblems(password);
  if (problems.length > 0) {
    throw new Error(`Password validation failed:\n${problems.join("\n")}`);
  }

  return { email, password };
}

export async function createUser(): Promise<void> {
  try {
    console.log("Creating new user...");

    const { email, password } = await getInput();

    console.log("Generating secure password hash...");
    const passwordHash = await hashPassword(password, NEW_ACCOUNT_ROUNDS);

    /* Written and committed: an uncommitted account would stop every sync. */
    const filepath = await createAccount(getContentDirectory(), {
      email,
      passwordHash,
    });

    console.log(`✅ User created successfully!`);
    console.log(`📧 Email: ${email}`);
    console.log(`📁 Saved to: ${filepath}`);
  } catch (error) {
    console.error("❌ Error creating user:");
    if (error instanceof Error) {
      console.error(error.message);
    } else {
      console.error("An unknown error occurred");
    }
    process.exit(1);
  }
}

// Only run if this file is executed directly
if (require.main === module) {
  createUser();
}
