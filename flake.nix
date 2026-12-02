{
  description = "Solux static PWA";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  };

  outputs =
    { nixpkgs, ... }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};
      nodejs = pkgs.nodejs_24;
      # Only the build inputs: docs, workflows and e2e changes must not change the artifact.
      buildSource = pkgs.lib.fileset.toSource {
        root = ./.;
        fileset = pkgs.lib.fileset.unions [
          ./package.json
          ./package-lock.json
          ./index.html
          ./vite.config.ts
          ./vitest.config.ts
          ./tsconfig.json
          ./tsconfig.app.json
          ./tsconfig.node.json
          ./public
          ./src
          ./scripts
        ];
      };
      site = pkgs.buildNpmPackage {
        pname = "solux";
        version = "0.1.0";
        src = buildSource;

        inherit nodejs;
        npmDeps = pkgs.importNpmLock { npmRoot = buildSource; };
        npmConfigHook = pkgs.importNpmLock.npmConfigHook;
        npmFlags = [ "--ignore-scripts" ];

        env.PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";

        installPhase = ''
          runHook preInstall
          mkdir -p "$out"
          cp -r dist/. "$out"/
          runHook postInstall
        '';
      };
    in
    {
      packages.${system} = {
        inherit site;
        default = site;
      };

      checks.${system}.site =
        pkgs.runCommand "solux-site-check"
          {
            nativeBuildInputs = [ nodejs ];
          }
          ''
            node ${./scripts/deploy.js} --dry-run --dist ${site} --target "$TMPDIR/solux-target"
            touch "$out"
          '';

      formatter.${system} = pkgs.nixfmt;
    };
}
