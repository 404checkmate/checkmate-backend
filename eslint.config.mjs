// ESLint 9 flat config. 예전 .eslintrc.cjs 는 ESLint 9 가 읽지 않아 `npm run lint` 가 동작하지 않았다.
//
// 포맷(prettier)은 lint 에서 검사하지 않는다: 기존 코드 87개 파일에 포맷 차이가 480건 있어,
// 켜면 CI 가 바로 실패하거나 전체 재포맷으로 다른 브랜치와 충돌이 난다. 포맷은 `npm run format` 으로 따로 맞춘다.
import tsPlugin from '@typescript-eslint/eslint-plugin';
import prettierConfig from 'eslint-config-prettier';

export default [
  { ignores: ['dist/**', 'node_modules/**', 'coverage/**'] },
  ...tsPlugin.configs['flat/recommended'],
  prettierConfig,
  {
    files: ['**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
];
