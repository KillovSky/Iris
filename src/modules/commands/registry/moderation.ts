// Comandos de moderação e administração de grupos.
import type { CommandRegistry } from './types.js';

export const MODERATION_COMMANDS: CommandRegistry = {
  Manager: {
    place:    './manager/index.js',
    alias:    [
      'manager', 'promote', 'admin', 'demote', 'deadmin',
      'kick', 'remove', 'ban', 'banir', 'unban', 'desbanir',
      'warn', 'unwarn', 'warns',
      'muteall', 'silenciartodos', 'unmuteall', 'dessilenciartodos',
      'lock', 'soadm', 'onlyadms', 'unlock',
      'link', 'revokelink', 'groupinfo',
      'ephemeral', 'temporario', 'subject', 'renomear', 'nome',
      'desc', 'description', 'descricao',
      'add', 'unkick', 'softban', 'softkick',
      'joinapproval', 'approval', 'approvalmode',
      'photo', 'setphoto', 'fotodogrupo', 'addmode',
    ],
    category: 'moderation',
  },
  Handlers: {
    place:    './handlers/index.js',
    alias:    [
      'handlers', 'config', 'cfg', 'settings', 'setup', 'group',
      'configurar', 'configuracao', 'configuração', 'eventos', 'events',
    ],
    category: 'moderation',
  },
  Antilink: {
    place:    './antilink/index.js',
    alias:    ['antilink', 'anti-link', 'nolink', 'semlink'],
    category: 'moderation',
  },
  Mute: {
    place:    './mute/index.js',
    alias:    ['mute', 'mutar', 'silenciar', 'unmute', 'desmutar', 'dessilenciar'],
    category: 'moderation',
  },
  Nsfw: {
    place:    './nsfw/index.js',
    alias:    ['nsfw', 'adulto', 'adult'],
    category: 'moderation',
  },
  Poll: {
    place:    './poll/index.js',
    alias:    ['poll', 'votacao', 'eleicao', 'urna', 'enquete', 'votar'],
    category: 'moderation',
  },
  Regras: {
    place:    './regras/index.js',
    alias:    ['regras', 'regra', 'rules', 'rule', 'normas'],
    category: 'moderation',
  },
  Deletar: {
    place:    './deletar/index.js',
    alias:    ['del', 'deletar', 'apagar', 'delete', 'rmsg'],
    category: 'moderation',
  },
  Everyone: {
    place:    './everyone/index.js',
    alias:    ['everyone', 'all', 'todos'],
    category: 'moderation',
  },
  Autopilot: {
    place:    './autopilot/index.js',
    alias:    ['autopilot', 'automatico'],
    category: 'moderation',
  },
  Naoperturbe: {
    place:    './naoperturbe/index.js',
    alias:    ['naoperturbe', 'dnd', 'silencioautomatico'],
    category: 'moderation',
  },
  Somenteadmin: {
    place:    './somenteadmin/index.js',
    alias:    ['somenteadmin', 'onlyadmin', 'modoanuncio'],
    category: 'moderation',
  },
  Votarban: {
    place:    './votarban/index.js',
    alias:    ['votarban', 'votekick', 'banirvotacao'],
    category: 'moderation',
  },
  Quarentena: {
    place:    './quarentena/index.js',
    alias:    ['quarentena', 'quarantine'],
    category: 'moderation',
  },
  Backup: {
    place:    './backup/index.js',
    alias:    ['backup', 'backupgrupo'],
    category: 'moderation',
  },
  Agendarmsg: {
    place:    './agendarmsg/index.js',
    alias:    ['agendarmsg', 'mensagemrecorrente', 'lembreterecorrente'],
    category: 'moderation',
  },
} as const;
