import { browser } from '$app/env';
import { OptionSorter } from './services/option-sorter';

let instance: OptionSorter | null = null;

export function getOptionSorter(): OptionSorter {
	if (!browser) throw new Error('getOptionSorter() is browser-only');
	return instance ??= new OptionSorter();
}
