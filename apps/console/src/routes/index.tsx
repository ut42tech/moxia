import { createFileRoute } from '@tanstack/react-router';
import { ConsoleHome } from '@/accounts/console-home';

export const Route = createFileRoute('/')({ component: ConsoleHome });
