import { baseConfig } from '@finders-eaters/config/eslint'
import reactHooks from 'eslint-plugin-react-hooks'

export default [
  ...baseConfig,
  reactHooks.configs.flat['recommended-latest'],
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      // TanStack Router redirects by throwing the result of `redirect()`.
      '@typescript-eslint/only-throw-error': [
        'error',
        { allow: [{ from: 'package', package: '@tanstack/router-core', name: 'Redirect' }] },
      ],
    },
  },
]
