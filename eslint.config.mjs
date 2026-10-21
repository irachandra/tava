export default [
 {ignores:['node_modules/**','dist/**','.vinext/**','.wrangler/**','.sites-runtime/**']},
 {
  files:['public/*.{js,mjs}','scripts/{check-app,audit-project}.mjs'],
  languageOptions:{ecmaVersion:'latest',sourceType:'module'},
  rules:{'no-unused-vars':['error',{args:'after-used',caughtErrors:'none',ignoreRestSiblings:true}]},
 },
];
