package holosol_test

import (
	"fmt"

	holosol "github.com/staccDOTsol/holosol-adapters/go"
)

func ExampleSessionURL() {
	solURL, _ := holosol.SessionURL("hs_demo_token", "solana")
	baseURL, _ := holosol.SessionURL("hs_demo_token", "base")
	rhURL, _ := holosol.SessionURL("hs_demo_token", "4663")
	fmt.Println(solURL)
	fmt.Println(baseURL)
	fmt.Println(rhURL)
	// Output:
	// https://holosol.xyz/s/hs_demo_token
	// https://holosol.xyz/s/hs_demo_token/evm/base
	// https://holosol.xyz/s/hs_demo_token/evm/robinhood
}

func ExampleChainURL() {
	fmt.Println(holosol.MustChainURL("solana"))
	fmt.Println(holosol.MustChainURL("ethereum"))
	fmt.Println(holosol.MustChainURL("robinhood"))
	// Output:
	// https://holosol.xyz/rpc
	// https://holosol.xyz/evm/ethereum
	// https://holosol.xyz/evm/robinhood
}
