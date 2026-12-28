const path = require('path');
const webpack = require('webpack');
const CopyWebpackPlugin = require('copy-webpack-plugin');

const sourcePath = path.resolve(__dirname, 'src/main/assets/js');
const govukFrontend = require(path.resolve(__dirname, 'webpack/govukFrontend'));
const scss = require(path.resolve(__dirname, 'webpack/scss'));
const HtmlWebpack = require(path.resolve(__dirname, 'webpack/htmlWebpack'));

const locales = path.resolve(__dirname, 'src/main/assets/locales');
const pdfjsDist = path.dirname(require.resolve('pdfjs-dist/package.json'));

const devMode = process.env.NODE_ENV !== 'production';
const fileNameSuffix = devMode ? '-dev' : '.[contenthash]';
const filename = `[name]${fileNameSuffix}.js`;

const appEntry = path.resolve(sourcePath, 'index.ts');
const entry = devMode
  ? ['webpack-hot-middleware/client?path=/__webpack_hmr&reload=true&overlay=true', appEntry]
  : appEntry;

module.exports = {
  plugins: [
    ...govukFrontend.plugins,
    ...scss.plugins,
    ...HtmlWebpack.plugins,
    new CopyWebpackPlugin({
      patterns: [
        { from: locales, to: 'locales' },
        { from: path.resolve(pdfjsDist, 'build/pdf.worker.min.mjs'), to: 'pdfjs/pdf.worker.min.mjs' },
        { from: path.resolve(pdfjsDist, 'wasm'), to: 'pdfjs/wasm' },
        { from: path.resolve(pdfjsDist, 'standard_fonts'), to: 'pdfjs/standard_fonts' },
      ],
    }),
    ...(devMode ? [new webpack.HotModuleReplacementPlugin()] : []),
  ],
  entry,
  mode: devMode ? 'development' : 'production',
  // Production maps go outside public/ so they are never served; rebuild a commit to get them back.
  devtool: devMode ? 'source-map' : 'hidden-source-map',
  module: {
    rules: [
      ...scss.rules,
      {
        test: /\.ts$/,
        // ES modules let webpack split the make order editor into its own chunk.
        use: { loader: 'ts-loader', options: { compilerOptions: { module: 'es2020' } } },
        exclude: /node_modules/,
      },
    ],
  },
  resolve: {
    extensions: ['.ts', '.js'],
    alias: {
      '@utils': path.resolve(__dirname, 'src/main/utils'),
    },
  },
  output: {
    path: path.resolve(__dirname, 'src/main/public/'),
    publicPath: '/',
    filename,
    chunkFilename: filename,
    sourceMapFilename: devMode ? '[file].map' : '../sourcemaps/[file].map',
  },
};
