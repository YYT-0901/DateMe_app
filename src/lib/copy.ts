import { ApiError } from '../api/client'
import { getActiveLocale, messagesFor, type Locale } from './i18n'

export function invalidPasswordMessage(locale: Locale = getActiveLocale()) {
  return messagesFor(locale).invalidPasswordMessage
}

export function zonesFor(locale: Locale = getActiveLocale()) {
  return messagesFor(locale).zones
}

export function statusLabel(status: string, locale: Locale = getActiveLocale()) {
  const labels = messagesFor(locale).statusLabels
  return Object.hasOwn(labels, status) ? labels[status] : status
}

export class InputError extends Error {}

export function errorMessage(error: unknown, locale: Locale = getActiveLocale()) {
  if (error instanceof InputError) return error.message
  const catalog = messagesFor(locale)
  if (error instanceof ApiError && Object.hasOwn(catalog.errorLabels, error.code)) {
    return catalog.errorLabels[error.code]
  }
  return catalog.app.fallbackError
}
