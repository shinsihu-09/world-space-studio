# F08-053 NEON lake candidate screen

The public EFI daily export is used to locate periods with concurrent
temperature, oxygen and chlorophyll-a. May 1 through October 31, 2024 is
fixed for Crampton Lake (CRAM) and Little Rock Lake (LIRO).

    python daily.py efi-current.csv.gz OUTPUT_DIRECTORY

The source is available at
https://sdsc.osn.xsede.org/bio230014-bucket01/challenges/targets/project_id=neon4cast/duration=P1D/aquatics-targets.csv.gz

The daily observations cannot be used as exact hourly endpoints. Download
the underlying native NEON packages before applying F08's hourly screen.

    python catalog.py PACKAGE_DIRECTORY
    python catalog.py PACKAGE_DIRECTORY air

The authenticated package catalogue expects an authorized NEON credential
through the `NEON_API_TOKEN` environment variable. Authentication details
are available at https://data.neonscience.org/data-api/authentication/.
Package catalogues may include signed download links. Handle authenticated
catalogues as temporary local data.
