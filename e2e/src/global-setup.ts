import { checkServices, targetName } from './target';

export default async function globalSetup(): Promise<void> {
  await checkServices(targetName(process.env));
}
