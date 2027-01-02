/**
 * Small, dependency-free JSON Schema subset validator for adapter input/output
 * contracts. It supports the keywords used by Forge adapters; unsupported
 * keywords are ignored (never treated as a pass for malformed data that the
 * supported keywords can reject).
 */

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

function typeMatches(type, value) {
  if (type === 'object') return isObject(value)
  if (type === 'array') return Array.isArray(value)
  if (type === 'integer') return Number.isInteger(value)
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value)
  if (type === 'string') return typeof value === 'string'
  if (type === 'boolean') return typeof value === 'boolean'
  if (type === 'null') return value === null
  return true
}

export function validateJsonSchema(schema, value, path = '$') {
  const errors = []
  if (!isObject(schema)) return { ok: false, errors: [`${path}: schema must be an object`] }
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type]
    if (!types.some((type) => typeMatches(type, value))) {
      return { ok: false, errors: [`${path}: expected ${types.join('|')}`] }
    }
  }
  if (schema.enum !== undefined) {
    if (!Array.isArray(schema.enum) || !schema.enum.some((item) => Object.is(item, value))) {
      errors.push(`${path}: value is not in enum`)
    }
  }
  if (schema.const !== undefined && !Object.is(schema.const, value)) errors.push(`${path}: value does not match const`)
  if (schema.oneOf !== undefined || schema.anyOf !== undefined) {
    const variants = schema.oneOf ?? schema.anyOf
    const valid = Array.isArray(variants)
      ? variants.map((item) => validateJsonSchema(item, value, path)).filter((result) => result.ok).length : 0
    if (schema.oneOf !== undefined && valid !== 1) errors.push(`${path}: must match exactly one schema`)
    if (schema.anyOf !== undefined && valid < 1) errors.push(`${path}: must match at least one schema`)
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push(`${path}: shorter than minLength`)
    if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push(`${path}: longer than maxLength`)
    if (schema.pattern !== undefined) {
      try { if (!new RegExp(schema.pattern).test(value)) errors.push(`${path}: does not match pattern`) }
      catch { errors.push(`${path}: invalid schema pattern`) }
    }
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path}: below minimum`)
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path}: above maximum`)
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) {
      errors.push(`${path}: not above exclusiveMinimum`)
    }
    if (schema.exclusiveMaximum !== undefined && value >= schema.exclusiveMaximum) {
      errors.push(`${path}: not below exclusiveMaximum`)
    }
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path}: fewer than minItems`)
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${path}: more than maxItems`)
    if (schema.items !== undefined && isObject(schema.items)) {
      value.forEach((item, index) => {
        const result = validateJsonSchema(schema.items, item, `${path}[${index}]`)
        errors.push(...result.errors)
      })
    }
  }
  if (isObject(value)) {
    const properties = isObject(schema.properties) ? schema.properties : {}
    if (Array.isArray(schema.required)) {
      for (const key of schema.required) {
        if (!Object.hasOwn(value, key)) errors.push(`${path}.${key}: required`)
      }
    }
    for (const [key, child] of Object.entries(properties)) {
      if (Object.hasOwn(value, key)) {
        const result = validateJsonSchema(child, value[key], `${path}.${key}`)
        errors.push(...result.errors)
      }
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!Object.hasOwn(properties, key)) errors.push(`${path}.${key}: additional property not allowed`)
      }
    } else if (isObject(schema.additionalProperties)) {
      for (const key of Object.keys(value)) {
        if (!Object.hasOwn(properties, key)) {
          const result = validateJsonSchema(schema.additionalProperties, value[key], `${path}.${key}`)
          errors.push(...result.errors)
        }
      }
    }
  }
  return { ok: errors.length === 0, errors }
}

export default validateJsonSchema
