import { registerPlugin } from '@capacitor/core';

export interface RingrTonesPlugin {
  setRingtone(options: {
    path: string;
    fileName: string;
    category: 'ringtones' | 'alarms' | 'notifications';
  }): Promise<{ uri: string; pickerLaunched?: boolean; soundSettingsOpened?: boolean }>;
  openSoundSettings(): Promise<{ opened: boolean }>;
}

export const RingrTones = registerPlugin<RingrTonesPlugin>('RingrTones');