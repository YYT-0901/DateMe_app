export const fieldValue = (data: FormData, name: string) => String(data.get(name) ?? '')

export const minRegistrationPasswordLength = 6
export const maxPasswordBytes = 256
