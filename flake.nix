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
      site = pkgs.buildNpmPackage {
        pname = "solux";
        version = "0.1.0";
        src = ./.;

        inherit nodejs;
        npmDeps = pkgs.importNpmLock { npmRoot = ./.; };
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
            node ${./.}/scripts/deploy.js --dry-run --dist ${site} --target "$TMPDIR/solux-target"
            touch "$out"
          '';

      formatter.${system} = pkgs.nixfmt;
    };
}
