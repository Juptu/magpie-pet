param([string]$Evidence)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName PresentationFramework,PresentationCore,WindowsBase,System.Xaml,System.Web.Extensions
$references = @(
    [System.Windows.Window].Assembly.Location,
    [System.Windows.Media.Brushes].Assembly.Location,
    [System.Windows.Threading.Dispatcher].Assembly.Location,
    [System.Xaml.XamlReader].Assembly.Location,
    [System.Web.Script.Serialization.JavaScriptSerializer].Assembly.Location,
    'System.dll', 'System.Core.dll'
)
# PetWindow.cs already carries every using directive.
# Pet2D.cs is appended after its type definitions, so its own using lines
# must be stripped or Add-Type rejects them mid-file.
$pet2d = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'Pet2D.cs'), [Text.Encoding]::UTF8) `
    -replace '(?m)^using [^;]+;\r?\n', ''
$source = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PetWindow.cs'), [Text.Encoding]::UTF8) + "`n" + $pet2d
Add-Type -TypeDefinition $source -ReferencedAssemblies $references
[PetWindow]::Run((Join-Path $PSScriptRoot 'cats.png'), $Evidence, $env:MAGPIE_PET_SPRITES)
