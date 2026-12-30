import firebaseRulesPlugin from "@firebase/eslint-plugin-security-rules";

export default [
  {
    ignores: ["dist/**/*", ".next/**/*", "node_modules/**/*"],
  },
  {
    files: ["firestore.rules"],
    ...firebaseRulesPlugin.configs["flat/recommended"],
  },
];
