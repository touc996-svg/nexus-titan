export class ApiError extends Error {constructor(code,status=400){super(code);this.status=status}}
export function requireAccess(ok,code,status=400){if(!ok)throw new ApiError(code,status)}
