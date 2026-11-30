import { defineConfig, triggers } from 'cf/config'

export default defineConfig({
  worker: {
    name: 'notesdesktop-reminders',
    entrypoint: './src/index.ts',
    compatibilityDate: '2026-03-15',
    triggers: [triggers.scheduled({ schedule: '* * * * *' })],
  },
})
